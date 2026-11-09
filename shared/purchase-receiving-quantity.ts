/**
 * G01/G02: pure, side-effect-free receiving arithmetic.
 * NO stock posting, payable creation or permission decision happens here.
 * Call only inside an authenticated, tenant-scoped locked receipt transaction.
 */
export type PurchaseReceiptQuantityInput={
  orderedPacks:string;
  baseUnitsPerPack:string;
  receivedBeforeBaseUnits:string;
  receivePacks:string;
  costPerPackMinor:string;
};
export type PurchaseReceiptQuantityPlan={
  orderedBaseUnits:string;
  previousReceivedBaseUnits:string;
  receivedBaseUnits:string;
  cumulativeReceivedBaseUnits:string;
  remainingBaseUnits:string;
  receiptCostMinor:string;
  cumulativeReceivedCostMinor:string;
  fullyReceived:boolean;
};
const MAX_BASE_UNITS=1_000_000_000n;
const MAX_MONEY=9_007_199_254_740_991n;
const MAX_PACK_COST=10_000_000_000n;
function nonnegativeInteger(raw:string,label:string,limit:bigint):bigint{
  if(typeof raw!=='string'||!/^(0|[1-9][0-9]*)$/.test(raw))throw new RangeError(label+' must be a non-negative integer string');
  const n=BigInt(raw);
  if(n>limit)throw new RangeError(label+' exceeds permitted range');
  return n;
}
function packsInThousandths(raw:string,label:string):bigint{
  if(typeof raw!=='string'||!/^(0|[1-9][0-9]*)(?:\.[0-9]{1,3})?$/.test(raw))
    throw new RangeError(label+' must be an exact decimal with at most 3 places');
  const [whole,decimal='']=raw.split('.');
  const milli=BigInt(whole)*1000n+BigInt(decimal.padEnd(3,'0')||'0');
  if(milli>1_000_000_000n)throw new RangeError(label+' exceeds 1,000,000 packs');
  return milli;
}
function roundMoney(numerator:bigint,denominator:bigint):bigint{
  // Nonnegative, exact half-up rounding. No binary floating point.
  const value=(numerator*2n+denominator)/(denominator*2n);
  if(value>MAX_MONEY)throw new RangeError('purchase value exceeds safe money range');
  return value;
}
export function planPurchaseReceiptQuantity(input:PurchaseReceiptQuantityInput):PurchaseReceiptQuantityPlan{
  const orderMilli=packsInThousandths(input.orderedPacks,'orderedPacks');
  const receiveMilli=packsInThousandths(input.receivePacks,'receivePacks');
  const packSize=nonnegativeInteger(input.baseUnitsPerPack,'baseUnitsPerPack',MAX_BASE_UNITS);
  const oldBase=nonnegativeInteger(input.receivedBeforeBaseUnits,'receivedBeforeBaseUnits',MAX_BASE_UNITS);
  const cost=nonnegativeInteger(input.costPerPackMinor,'costPerPackMinor',MAX_PACK_COST);
  if(orderMilli===0n||receiveMilli===0n||packSize===0n)
    throw new RangeError('ordered and received quantities and pack size must be positive');
  const totalNumerator=orderMilli*packSize;
  const deltaNumerator=receiveMilli*packSize;
  if(totalNumerator%1000n!==0n||deltaNumerator%1000n!==0n)
    throw new RangeError('pack conversion would create fractional base units');
  const ordered=totalNumerator/1000n,delta=deltaNumerator/1000n;
  if(ordered>MAX_BASE_UNITS||delta>MAX_BASE_UNITS)
    throw new RangeError('stock exceeds permitted range');
  if(oldBase>ordered)throw new RangeError('previous receiving exceeds purchase order');
  const next=oldBase+delta;
  if(next>ordered)throw new RangeError('received quantity exceeds outstanding order quantity');
  // Allocate cost by the difference of cumulative rounded amounts so receiving
  // in any number of batches cannot accumulate separate-rounding errors.
  const oldCost=roundMoney(oldBase*cost,packSize);
  const nextCost=roundMoney(next*cost,packSize);
  return {
    orderedBaseUnits:ordered.toString(),
    previousReceivedBaseUnits:oldBase.toString(),
    receivedBaseUnits:delta.toString(),
    cumulativeReceivedBaseUnits:next.toString(),
    remainingBaseUnits:(ordered-next).toString(),
    receiptCostMinor:(nextCost-oldCost).toString(),
    cumulativeReceivedCostMinor:nextCost.toString(),
    fullyReceived:next===ordered
  };
}
